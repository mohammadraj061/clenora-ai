import { useEffect, useState } from 'react';

interface AdConfig {
  adsEnabled: boolean;
  adsenseClientId: string;
  adsenseScript: string;
  headerAdCode: string;
  sidebarAdCode: string;
  resultsAdCode: string;
  humanizerAdCode: string;
}

export function AdSlot({ slot, className = '' }: { slot: 'header' | 'sidebar' | 'results' | 'humanizer'; className?: string }) {
  const [config, setConfig] = useState<AdConfig | null>(null);

  useEffect(() => {
    fetch('/api/ads/config')
      .then((r) => r.json())
      .then((data: AdConfig) => {
        setConfig(data);
        if (data.adsEnabled && data.adsenseClientId && !document.getElementById('adsense-script')) {
          const script = document.createElement('script');
          script.id = 'adsense-script';
          script.async = true;
          script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${data.adsenseClientId}`;
          script.crossOrigin = 'anonymous';
          document.head.appendChild(script);
        }
      })
      .catch(() => {});
  }, []);

  if (!config || !config.adsEnabled) return null;

  let code = '';
  if (slot === 'header') code = config.headerAdCode;
  if (slot === 'sidebar') code = config.sidebarAdCode;
  if (slot === 'results') code = config.resultsAdCode;
  if (slot === 'humanizer') code = config.humanizerAdCode;

  if (!code.trim()) return null;

  return (
    <div
      className={`my-4 p-2 rounded-xl bg-slate-100/60 border border-slate-200/80 text-center overflow-hidden min-h-[90px] flex items-center justify-center ${className}`}
    >
      <div
        className="w-full text-xs font-sans"
        dangerouslySetInnerHTML={{ __html: code }}
      />
    </div>
  );
}
