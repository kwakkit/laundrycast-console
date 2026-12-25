import { useEffect } from 'react';
import { Capacitor } from '@capacitor/core';

const SCRIPT = '/_vercel/speed-insights/script.js';

declare global {
  interface Window {
    si?: (...params: unknown[]) => void;
    siq?: unknown[][];
  }
}

/** Vercel Speed Insights(화면 속도 측정). 이 경로는 Vercel 웹에만 있어 앱에서는 부르지 않는다. */
export function SpeedInsights() {
  useEffect(() => {
    if (Capacitor.isNativePlatform() || document.head.querySelector(`script[src="${SCRIPT}"]`)) return;
    window.si ??= (...params) => {
      (window.siq ??= []).push(params);
    };
    const script = document.createElement('script');
    script.src = SCRIPT;
    script.defer = true;
    document.head.appendChild(script);
  }, []);
  return null;
}
