const TWA_REFERRER_KEY = 'marbete_twa_referrer_detected';
const LEGACY_APK_OVERRIDE_KEY = 'marbete_apk_mode_override';

export type RuntimeEnv = 'apk' | 'browser';

export function detectApkEnvironment(): boolean {
  if (typeof window === 'undefined') return false;

  try {
    window.sessionStorage.removeItem(LEGACY_APK_OVERRIDE_KEY);
  } catch {
    // ignore storage errors
  }

  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    window.matchMedia('(display-mode: minimal-ui)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;

  const hasAndroidTwaReferrer =
    typeof document !== 'undefined' &&
    document.referrer.toLowerCase().startsWith('android-app://');

  let persistedTwaSession = false;
  try {
    if (hasAndroidTwaReferrer) {
      window.sessionStorage.setItem(TWA_REFERRER_KEY, '1');
      persistedTwaSession = true;
    } else {
      persistedTwaSession = window.sessionStorage.getItem(TWA_REFERRER_KEY) === '1';
    }
  } catch {
    persistedTwaSession = hasAndroidTwaReferrer;
  }

  const ua = window.navigator.userAgent || '';
  const isAndroid = /Android/i.test(ua);
  const isAndroidWebView = isAndroid && /;\s*wv\)/i.test(ua);
  const isAndroidStandalone = isAndroid && isStandalone;

  return isAndroidStandalone || hasAndroidTwaReferrer || persistedTwaSession || isAndroidWebView;
}

export function getRuntimeEnv(): RuntimeEnv {
  return detectApkEnvironment() ? 'apk' : 'browser';
}
