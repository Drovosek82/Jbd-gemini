import React, { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { mqttCloudService } from '../lib/mqttCloudService';
import { langManager } from '../lib/i18n';

interface LegacyMqttBannerProps {
  className?: string;
}

export const LegacyMqttBanner: React.FC<LegacyMqttBannerProps> = ({ className = '' }) => {
  const [, setTick] = useState(0);

  useEffect(() => {
    const bump = () => setTick((v) => v + 1);
    const u1 = mqttCloudService.subscribe(bump);
    const u2 = langManager.subscribe(bump);
    return () => {
      u1();
      u2();
    };
  }, []);

  if (!mqttCloudService.legacyOnlyDetected) return null;

  const uk = langManager.lang === 'uk';
  return (
    <div
      role="alert"
      className={`rounded-2xl border border-amber-500/50 bg-amber-500/12 p-3.5 sm:p-4 flex items-start gap-3 text-xs sm:text-sm ${className}`}
    >
      <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
      <p className="text-amber-200 leading-relaxed font-medium">
        {mqttCloudService.getLegacyMqttMessage(uk)}
      </p>
    </div>
  );
};
