import React, { useState, useEffect } from 'react';
import { esp32WifiService, MeshNodeInfo } from '../lib/esp32WifiService';
import { mqttCloudService } from '../lib/mqttCloudService';
import { bleManager } from '../lib/bleManager';
import {
  Layers,
  Zap,
  Battery,
  Activity,
  CheckCircle2,
  Clock,
  RefreshCw,
  Server,
  ArrowUpRight,
  ArrowDownRight,
  ChevronRight,
  Cpu,
  Wifi,
  Radio,
  Share2,
} from 'lucide-react';

interface FleetDashboardProps {
  onSelectBms: (deviceName: string) => void;
}

export const FleetDashboard: React.FC<FleetDashboardProps> = ({ onSelectBms }) => {
  const [, setTick] = useState(0);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterState, setFilterState] = useState<'all' | 'online' | 'offline'>('all');
  const [isRefreshing, setIsRefreshing] = useState(false);

  useEffect(() => {
    const unsub = esp32WifiService.subscribe(() => setTick((t) => t + 1));
    return unsub;
  }, []);

  const nodes = esp32WifiService.nodesList;
  const isConnected = esp32WifiService.isConnected();
  const selectedNodeId = esp32WifiService.selectedNodeId;

  const handleManualRefresh = async () => {
    setIsRefreshing(true);
    await esp32WifiService.fetchNodes();
    await esp32WifiService.fetchActiveNodeTelemetry();
    setIsRefreshing(false);
  };

  const handleSelectNode = (node: MeshNodeInfo) => {
    esp32WifiService.selectNode(node.id);
    onSelectBms(node.name);
  };

  // Aggregated Stats
  const onlineNodes = nodes.filter((n) => n.online);
  const onlineCount = onlineNodes.length;
  const totalPowerW = nodes.reduce((sum, n) => sum + (n.online ? n.power || 0 : 0), 0);
  const totalPowerKw = (totalPowerW / 1000).toFixed(2);
  const totalCurrentA = nodes.reduce((sum, n) => sum + (n.online ? n.current || 0 : 0), 0);
  const isFleetCharging = totalCurrentA > 0.5;
  const isFleetDischarging = totalCurrentA < -0.5;
  const avgSoc = onlineCount > 0 ? Math.round(onlineNodes.reduce((sum, n) => sum + (n.soc || 0), 0) / onlineCount) : 0;
  const totalRemainingAh = nodes.reduce((sum, n) => sum + (n.online ? n.capacityRemaining || 0 : 0), 0);
  const totalNominalAh = nodes.reduce((sum, n) => sum + (n.capacityTotal || 100), 0);

  const filteredNodes = nodes.filter((node) => {
    const matchesSearch =
      node.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      `нода ${node.id}`.includes(searchTerm.toLowerCase()) ||
      `#${node.id}`.includes(searchTerm.toLowerCase());
    if (!matchesSearch) return false;
    if (filterState === 'online') return node.online;
    if (filterState === 'offline') return !node.online;
    return true;
  });

  return (
    <div className="space-y-6">
      {/* Top Banner & Control */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6 shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center space-x-3">
          <div className="p-3 rounded-xl bg-cyan-500/20 text-cyan-400 border border-cyan-500/30">
            <Layers className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center space-x-2">
              <h2 className="text-lg font-bold text-white tracking-tight">
                Розподілена Мережа 10 Батарей (ESP-NOW + Wi-Fi Хаб)
              </h2>
              <span className="text-xs px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-400 font-mono font-bold border border-cyan-500/30">
                10 Nodes Mesh
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-1 flex items-center space-x-2">
              <span className="inline-block w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <span>
                Хаб ESP32-S3 • Канал: {esp32WifiService.hubChannel} •{' '}
                {mqttCloudService.connectionState === 'connected'
                  ? (mqttCloudService.isHubOnline ? 'Хмара: підключено' : 'Хмара: офлайн')
                  : 'Локальний Wi-Fi (HTTP)'}
                {mqttCloudService.fwVersion ? ` • FW: ${mqttCloudService.fwVersion}` : ''}
              </span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {mqttCloudService.connectionState === 'connected' && (
            <button
              onClick={() => {
                if (!mqttCloudService.allowOta) return;
                if (window.confirm('Оновити прошивку хаба? Хаб перезавантажиться.')) {
                  mqttCloudService.publishOtaUpdate();
                }
              }}
              disabled={!mqttCloudService.allowOta}
              title={
                mqttCloudService.allowOta
                  ? 'Надіслати команду {"ota":"update"} хабу'
                  : 'Увімкніть дозвіл віддаленого оновлення у налаштуваннях хаба'
              }
              className="px-3 py-2 rounded-xl bg-amber-600/20 hover:bg-amber-600/30 disabled:opacity-40 disabled:cursor-not-allowed text-amber-300 border border-amber-500/40 text-xs font-semibold flex items-center space-x-2 transition-all cursor-pointer"
            >
              <span>Оновити прошивку хаба</span>
            </button>
          )}
          <button
            onClick={handleManualRefresh}
            disabled={isRefreshing}
            className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold flex items-center space-x-2 transition-all cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-cyan-400' : ''}`} />
            <span>Оновити мережу</span>
          </button>
        </div>
      </div>

      {/* Aggregated Fleet Metrics Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Total Power */}
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 shadow-lg flex items-center justify-between">
          <div>
            <span className="text-xs text-slate-400 font-medium">Сумарна Потужність</span>
            <div className="flex items-baseline space-x-1.5 mt-1">
              <span className="text-2xl font-black font-mono tracking-tight text-white">
                {Math.abs(Number(totalPowerKw))}
              </span>
              <span className="text-xs text-slate-400 font-bold">кВт</span>
            </div>
            <div className="flex items-center space-x-1 mt-1 text-[11px] font-medium">
              {isFleetCharging ? (
                <span className="text-emerald-400 flex items-center">
                  <ArrowUpRight className="w-3 h-3 mr-0.5" /> Зарядка всієї мережі ({totalCurrentA.toFixed(1)} A)
                </span>
              ) : isFleetDischarging ? (
                <span className="text-amber-400 flex items-center">
                  <ArrowDownRight className="w-3 h-3 mr-0.5" /> Розрядка ({Math.abs(totalCurrentA).toFixed(1)} A)
                </span>
              ) : (
                <span className="text-slate-400">Струм у спокої (0.0 A)</span>
              )}
            </div>
          </div>
          <div className="p-3 bg-cyan-500/10 text-cyan-400 rounded-xl border border-cyan-500/20">
            <Zap className="w-6 h-6" />
          </div>
        </div>

        {/* Online Fleet Ratio */}
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 shadow-lg flex items-center justify-between">
          <div>
            <span className="text-xs text-slate-400 font-medium">Батареї на зв'язку</span>
            <div className="flex items-baseline space-x-1.5 mt-1">
              <span className="text-2xl font-black font-mono tracking-tight text-emerald-400">
                {onlineCount}
              </span>
              <span className="text-xs text-slate-400 font-bold">/ 10 активні</span>
            </div>
            <div className="text-[11px] text-slate-400 mt-1">
              {10 - onlineCount > 0 ? `${10 - onlineCount} очікують підключення` : 'Всі вузли активні'}
            </div>
          </div>
          <div className="p-3 bg-emerald-500/10 text-emerald-400 rounded-xl border border-emerald-500/20">
            <Server className="w-6 h-6" />
          </div>
        </div>

        {/* Average SoC */}
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 shadow-lg flex items-center justify-between">
          <div>
            <span className="text-xs text-slate-400 font-medium">Середній заряд (SoC)</span>
            <div className="flex items-baseline space-x-1.5 mt-1">
              <span className="text-2xl font-black font-mono tracking-tight text-white">{avgSoc}</span>
              <span className="text-xs text-slate-400 font-bold">%</span>
            </div>
            <div className="w-24 bg-slate-800 h-1.5 rounded-full overflow-hidden mt-2">
              <div
                className="bg-gradient-to-r from-emerald-500 to-cyan-400 h-full rounded-full transition-all duration-500"
                style={{ width: `${avgSoc}%` }}
              />
            </div>
          </div>
          <div className="p-3 bg-blue-500/10 text-blue-400 rounded-xl border border-blue-500/20">
            <Battery className="w-6 h-6" />
          </div>
        </div>

        {/* Total Energy Capacity */}
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 shadow-lg flex items-center justify-between">
          <div>
            <span className="text-xs text-slate-400 font-medium">Сумарна Ємність</span>
            <div className="flex items-baseline space-x-1.5 mt-1">
              <span className="text-2xl font-black font-mono tracking-tight text-white">
                {Math.round(totalRemainingAh)}
              </span>
              <span className="text-xs text-slate-400 font-bold">/ {totalNominalAh} Ah</span>
            </div>
            <div className="text-[11px] text-slate-400 mt-1">
              Запасення: ~{((totalRemainingAh * 51.2) / 1000).toFixed(1)} кВт·год
            </div>
          </div>
          <div className="p-3 bg-purple-500/10 text-purple-400 rounded-xl border border-purple-500/20">
            <Activity className="w-6 h-6" />
          </div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-slate-900/60 p-3 rounded-2xl border border-slate-800">
        <div className="flex items-center space-x-2">
          <button
            onClick={() => setFilterState('all')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
              filterState === 'all'
                ? 'bg-cyan-600 text-white shadow'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
            }`}
          >
            Всі (10)
          </button>
          <button
            onClick={() => setFilterState('online')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
              filterState === 'online'
                ? 'bg-emerald-600 text-white shadow'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
            }`}
          >
            Онлайн ({onlineCount})
          </button>
          <button
            onClick={() => setFilterState('offline')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
              filterState === 'offline'
                ? 'bg-slate-700 text-white shadow'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
            }`}
          >
            Офлайн ({10 - onlineCount})
          </button>
        </div>

        <div className="relative">
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Пошук за назвою або #ноди..."
            className="w-full sm:w-64 bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
          />
        </div>
      </div>

      {/* 10-Battery Mesh Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        {filteredNodes.map((node) => {
          const isSelected = selectedNodeId === node.id;
          const isOnline = node.online;

          return (
            <div
              key={node.id}
              className={`bg-slate-900/90 border rounded-2xl p-5 shadow-xl transition-all duration-200 flex flex-col justify-between ${
                isSelected
                  ? 'border-cyan-500 shadow-cyan-950/40 ring-1 ring-cyan-500/50'
                  : isOnline
                  ? 'border-slate-800 hover:border-slate-700'
                  : 'border-slate-800/60 opacity-75'
              }`}
            >
              {/* Header */}
              <div>
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-2">
                    <span className="w-6 h-6 rounded-lg bg-cyan-950 border border-cyan-800/60 text-cyan-400 font-mono text-xs font-bold flex items-center justify-center">
                      #{node.id}
                    </span>
                    <h3 className="font-bold text-sm text-white truncate max-w-[140px]">{node.name}</h3>
                  </div>

                  <span
                    className={`inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                      isOnline
                        ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                        : 'bg-slate-800 text-slate-400 border-slate-700'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        isOnline ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'
                      }`}
                    />
                    <span>{isOnline ? 'Онлайн' : 'Офлайн'}</span>
                  </span>
                </div>

                {/* Battery SoC & Bar */}
                <div className="mt-4 bg-slate-950/80 p-3 rounded-xl border border-slate-800/80">
                  <div className="flex items-baseline justify-between">
                    <span className="text-xs text-slate-400 font-medium">Заряд (SoC)</span>
                    <div className="flex items-baseline space-x-1">
                      <span className="text-xl font-black font-mono text-white">{isOnline ? node.soc : 0}</span>
                      <span className="text-xs text-slate-400 font-bold">%</span>
                    </div>
                  </div>
                  <div className="w-full bg-slate-800 h-2 rounded-full overflow-hidden mt-2">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        !isOnline
                          ? 'bg-slate-700'
                          : node.soc > 50
                          ? 'bg-emerald-500'
                          : node.soc > 20
                          ? 'bg-amber-500'
                          : 'bg-rose-500'
                      }`}
                      style={{ width: `${isOnline ? node.soc : 0}%` }}
                    />
                  </div>
                </div>

                {/* Key Metrics Grid */}
                <div className="grid grid-cols-2 gap-2 mt-3">
                  <div className="bg-slate-950/50 p-2.5 rounded-xl border border-slate-800/60">
                    <span className="text-[10px] text-slate-400 block font-medium">Напруга</span>
                    <span className="text-sm font-bold font-mono text-white">
                      {isOnline ? node.voltage.toFixed(2) : '0.00'} V
                    </span>
                  </div>

                  <div className="bg-slate-950/50 p-2.5 rounded-xl border border-slate-800/60">
                    <span className="text-[10px] text-slate-400 block font-medium">Струм</span>
                    <span
                      className={`text-sm font-bold font-mono ${
                        !isOnline
                          ? 'text-slate-400'
                          : node.current > 0.2
                          ? 'text-emerald-400'
                          : node.current < -0.2
                          ? 'text-amber-400'
                          : 'text-slate-300'
                      }`}
                    >
                      {isOnline ? node.current.toFixed(1) : '0.0'} A
                    </span>
                  </div>

                  <div className="bg-slate-950/50 p-2.5 rounded-xl border border-slate-800/60">
                    <span className="text-[10px] text-slate-400 block font-medium">Потужність</span>
                    <span className="text-sm font-bold font-mono text-white">
                      {isOnline ? Math.round(node.power) : 0} W
                    </span>
                  </div>

                  <div className="bg-slate-950/50 p-2.5 rounded-xl border border-slate-800/60">
                    <span className="text-[10px] text-slate-400 block font-medium">Ємність</span>
                    <span className="text-sm font-bold font-mono text-white">
                      {isOnline ? node.capacityRemaining.toFixed(0) : 0} / {node.capacityTotal} Ah
                    </span>
                  </div>
                </div>
              </div>

              {/* Action Button */}
              <div className="mt-4 pt-3 border-t border-slate-800/60">
                {isSelected ? (
                  <button
                    disabled
                    className="w-full py-2 px-3 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-cyan-400 text-xs font-bold flex items-center justify-center space-x-1.5"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Обрано для керування</span>
                  </button>
                ) : (
                  <button
                    onClick={() => handleSelectNode(node)}
                    className="w-full py-2 px-3 rounded-xl bg-slate-800 hover:bg-cyan-600 hover:text-white border border-slate-700 hover:border-cyan-500 text-slate-300 text-xs font-bold flex items-center justify-center space-x-1.5 transition-all cursor-pointer"
                  >
                    <span>Перемкнутися на цю ноду</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
