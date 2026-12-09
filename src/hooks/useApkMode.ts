import { useEffect, useState } from 'react';

const APK_QUERY_OVERRIDE_KEY = 'marbete_apk_mode_override';

function detectApkEnvironment(): boolean {
  if (typeof window === 'undefined') return false;

  try {
    const params = new URLSearchParams(window.location.search);
    const apkParam = params.get('apk');
    if (apkParam === '1') {
      window.sessionStorage.setItem(APK_QUERY_OVERRIDE_KEY, '1');
      return true;
    }
    if (apkParam === '0') {
      window.sessionStorage.removeItem(APK_QUERY_OVERRIDE_KEY);
      return false;
    }
    if (window.sessionStorage.getItem(APK_QUERY_OVERRIDE_KEY) === '1') {
      return true;
    }
  } catch {
    // ignore storage/search errors
  }

  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    window.matchMedia('(display-mode: minimal-ui)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;

  const isAndroidTwa =
    typeof document !== 'undefined' &&
    document.referrer.toLowerCase().startsWith('android-app://');

  const ua = window.navigator.userAgent || '';
  const isAndroidWebView = /Android/i.test(ua) && /;\s*wv\)/i.test(ua);

  return isStandalone || isAndroidTwa || isAndroidWebView;
}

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
