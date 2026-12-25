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

  const isLegacy = mqttCloudService.legacyOnlyDetected;
  const isCmdSubFail = !isLegacy && mqttCloudService.isCmdSubBlocked;
  if (!isLegacy && !isCmdSubFail) return null;

  const uk = langManager.lang === 'uk';
  return (
    <div
      role="alert"
      className={`rounded-2xl border p-3.5 sm:p-4 flex items-start gap-3 text-xs sm:text-sm ${
        isCmdSubFail
          ? 'border-rose-500/50 bg-rose-500/12'
          : 'border-amber-500/50 bg-amber-500/12'
      } ${className}`}
    >
      <AlertTriangle
        className={`w-5 h-5 shrink-0 mt-0.5 ${isCmdSubFail ? 'text-rose-400' : 'text-amber-400'}`}
        aria-hidden="true"
      />
      <p className={`leading-relaxed font-medium ${isCmdSubFail ? 'text-rose-200' : 'text-amber-200'}`}>
        {isCmdSubFail
          ? mqttCloudService.getCmdSubFailedMessage(uk)
          : mqttCloudService.getLegacyMqttMessage(uk)}
      </p>
    </div>
  );
};
