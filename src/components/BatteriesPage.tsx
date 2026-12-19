import React, { useState, useEffect } from 'react';
import { Battery, Grid3X3 } from 'lucide-react';
import { Dashboard } from './Dashboard';
import { CellVoltages } from './CellVoltages';
import { esp32WifiService } from '../lib/esp32WifiService';
import { mqttCloudService } from '../lib/mqttCloudService';
import { langManager } from '../lib/i18n';
import { themeManager } from '../lib/themeManager';
import { InfoTip } from './InfoTip';

export type BatteriesSubTab = 'overview' | 'cells';

interface BatteriesPageProps {
  initialSubTab?: BatteriesSubTab;
  subTabSeq?: number;
}

export const BatteriesPage: React.FC<BatteriesPageProps> = ({
  initialSubTab = 'overview',
  subTabSeq = 0,
}) => {
  const [subTab, setSubTab] = useState<BatteriesSubTab>(initialSubTab);
  const [, setTick] = useState(0);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab, subTabSeq]);

  useEffect(() => {
    const u1 = esp32WifiService.subscribe(() => setTick((v) => v + 1));
    const u2 = langManager.subscribe(() => setTick((v) => v + 1));
    const u3 = themeManager.subscribe(() => setTick((v) => v + 1));
    const u4 = mqttCloudService.subscribe(() => setTick((v) => v + 1));
    const timer = window.setInterval(() => setTick((v) => v + 1), 5000);
    return () => {
      u1();
      u2();
      u3();
      u4();
      window.clearInterval(timer);
    };
  }, []);

  const uk = langManager.lang === 'uk';
  const isDark = themeManager.theme === 'dark';
  const isMqttHubOffline =
    mqttCloudService.connectionState === 'connected' &&
    !esp32WifiService.isDemoMode &&
    !mqttCloudService.isHubOnline;

  const nodes = [...esp32WifiService.nodesList]
    .map((n) => (isMqttHubOffline ? { ...n, online: false } : n))
    .sort((a, b) => {
      const ah = a.local || a.id === 1 ? 0 : 1;
      const bh = b.local || b.id === 1 ? 0 : 1;
      if (ah !== bh) return ah - bh;
      return a.id - b.id;
    });
  const selectedId = esp32WifiService.selectedNodeId;
  const selectedNode = nodes.find((n) => n.id === selectedId);

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Top Battery Selector Card */}
      <section className="jbd-card rounded-2xl p-4 space-y-3 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-base sm:text-lg font-bold truncate" style={{ color: 'var(--text-primary)' }}>
              {uk ? 'Батареї' : 'Batteries'}
            </h2>
            <InfoTip term="bms" />
            {selectedNode && (
              <span className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>
                · {selectedNode.local || selectedNode.id === 1 ? (uk ? 'Хаб' : 'Hub') : ''} #{selectedNode.id}{' '}
                {selectedNode.name ? `(${selectedNode.name})` : ''}
              </span>
            )}
          </div>
          <span className="text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
            {uk ? 'У мережі:' : 'Online:'} {nodes.filter((n) => n.online).length}/{nodes.length}
          </span>
        </div>

        {/* Scrollable Battery Pills (>= 44px touch height) */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none" role="tablist" aria-label={uk ? 'Вибір батареї' : 'Select battery'}>
          {nodes.slice(0, 10).map((node) => {
            const active = node.id === selectedId;
            const isHub = Boolean(node.local || node.id === 1);
            const stateText = node.online
              ? node.bmsConnected
                ? `${Math.round(node.soc || 0)}%`
                : uk ? 'без BMS' : 'no BMS'
              : uk ? 'офлайн' : 'offline';

            return (
              <button
                key={node.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => esp32WifiService.selectNode(node.id)}
                className={`min-h-[44px] min-w-[76px] px-3 py-2 rounded-xl border text-left transition-colors shrink-0 cursor-pointer flex flex-col justify-center ${
                  active
                    ? 'bg-cyan-600 text-white border-cyan-500 shadow-sm'
                    : isDark
                    ? 'bg-slate-900/70 border-slate-700/80 text-slate-200 hover:bg-slate-800'
                    : 'bg-slate-50 border-slate-300 text-slate-800 hover:bg-slate-100'
                }`}
              >
                <span className="text-xs font-bold leading-tight whitespace-nowrap">
                  #{node.id}{isHub ? (uk ? ' · Хаб' : ' · Hub') : ''}
                </span>
                <span
                  className={`text-[11px] tabular-nums leading-tight whitespace-nowrap ${
                    active ? 'text-cyan-50' : ''
                  }`}
                  style={!active ? { color: node.online ? 'var(--accent-emerald)' : 'var(--text-muted)' } : undefined}
                >
                  {stateText}
                </span>
              </button>
            );
          })}
        </div>

        {/* Sub-tabs: Overview / Cells */}
        <div
          className={`grid grid-cols-2 gap-1.5 p-1 rounded-xl border ${
            isDark ? 'bg-slate-950/70 border-slate-800' : 'bg-slate-100 border-slate-200'
          }`}
          role="tablist"
          aria-label={uk ? 'Розділ батареї' : 'Battery view'}
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'overview'}
            onClick={() => setSubTab('overview')}
            className={`min-h-[44px] px-3 py-2 rounded-lg text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
              subTab === 'overview'
                ? isDark
                  ? 'bg-cyan-600/25 text-cyan-300 border border-cyan-500/40'
                  : 'bg-white text-cyan-800 border border-slate-300 shadow-xs'
                : ''
            }`}
            style={subTab !== 'overview' ? { color: 'var(--text-muted)' } : undefined}
          >
            <Battery className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{uk ? 'Огляд' : 'Overview'}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'cells'}
            onClick={() => setSubTab('cells')}
            className={`min-h-[44px] px-3 py-2 rounded-lg text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
              subTab === 'cells'
                ? isDark
                  ? 'bg-cyan-600/25 text-cyan-300 border border-cyan-500/40'
                  : 'bg-white text-cyan-800 border border-slate-300 shadow-xs'
                : ''
            }`}
            style={subTab !== 'cells' ? { color: 'var(--text-muted)' } : undefined}
          >
            <Grid3X3 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{uk ? 'Комірки' : 'Cells'}</span>
          </button>
        </div>
      </section>

      {/* Active Sub-view */}
      {subTab === 'overview' ? <Dashboard /> : <CellVoltages />}
    </div>
  );
};
