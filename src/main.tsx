import { createRoot } from 'react-dom/client';
import { MotionConfig } from 'motion/react';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { flushPendingErrorLogs, installGlobalErrorListeners } from './utils/errorReporter';
import './index.css';

installGlobalErrorListeners();
void flushPendingErrorLogs();

// Actualización automática pensada para APK/TWA (PWABuilder):
// cuando se publica una nueva versión, el Service Worker se actualiza al volver a la app
// y recarga una sola vez de forma segura si ya había una versión previa instalada.
const hadPreviousController =
  typeof navigator !== 'undefined' &&
  'serviceWorker' in navigator &&
  Boolean(navigator.serviceWorker.controller);

let isRefreshingForUpdate = false;

if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadPreviousController || isRefreshingForUpdate) return;
    isRefreshingForUpdate = true;
    window.location.reload();
  });
}

registerSW({
  immediate: true,
  onRegisteredSW(_swUrl, registration) {
    if (!registration) return;

    const checkForUpdates = () => {
      if (document.visibilityState === 'visible') {
        void registration.update().catch(() => undefined);
      }
    };

    // Comprobar actualizaciones al abrir/regresar a la app en la handheld y cada 30 min.
    window.addEventListener('focus', checkForUpdates);
    document.addEventListener('visibilitychange', checkForUpdates);
    window.setInterval(checkForUpdates, 30 * 60 * 1000);
  },
});

createRoot(document.getElementById('root')!).render(
  <MotionConfig reducedMotion="user">
    <App />
  </MotionConfig>
);
