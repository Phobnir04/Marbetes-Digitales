export function isInsideIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

/**
 * Ejecuta window.print() y detecta si el sandbox del iframe (p. ej. vista previa
 * de AI Studio) bloqueó el cuadro de impresión sin mostrarlo al usuario.
 */
export function triggerNativePrint(): boolean {
  let didBeforePrint = false;
  const onBeforePrint = () => {
    didBeforePrint = true;
  };
  window.addEventListener('beforeprint', onBeforePrint);
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();

  try {
    window.print();
  } catch {
    window.removeEventListener('beforeprint', onBeforePrint);
    return false;
  }

  const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt;
  window.removeEventListener('beforeprint', onBeforePrint);

  if (isInsideIframe() && !didBeforePrint && elapsed < 60) {
    return false;
  }
  return true;
}
