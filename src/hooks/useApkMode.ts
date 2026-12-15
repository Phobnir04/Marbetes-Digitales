import { useEffect, useState } from 'react';
import { detectApkEnvironment } from '../utils/apkEnvironment';

/**
 * Detecta si la app se ejecuta como APK (TWA / WebView Android) o PWA instalada en modo standalone.
 */
export function useApkMode(): boolean {
  const [isApkMode, setIsApkMode] = useState<boolean>(() => detectApkEnvironment());

  useEffect(() => {
    const update = () => {
      setIsApkMode(detectApkEnvironment());
    };

    update();

    const queries = [
      '(display-mode: standalone)',
      '(display-mode: fullscreen)',
      '(display-mode: minimal-ui)',
    ].map((q) => window.matchMedia(q));

    for (const mq of queries) {
      mq.addEventListener?.('change', update);
    }
    window.addEventListener('appinstalled', update);

    return () => {
      for (const mq of queries) {
        mq.removeEventListener?.('change', update);
      }
      window.removeEventListener('appinstalled', update);
    };
  }, []);

  return isApkMode;
}
